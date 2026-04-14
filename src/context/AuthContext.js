import { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase/firebaseConfig';
import { getUser, getDonorByFirebaseUid, getNeedyByFirebaseUid } from '../services/firebaseApi';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [userType, setUserType] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isMockMode, setIsMockMode] = useState(false);

  // Mock authentication functions
  const mockLogin = (email, password, type = 'ADMIN') => {
    console.log('🔧 Mock login activated:', { email, type });
    
    const mockUser = {
      uid: `mock-${type.toLowerCase()}-${Date.now()}`,
      email: email,
      emailVerified: true
    };
    
    const mockProfile = {
      firebaseUid: mockUser.uid,
      email: email,
      userType: type,
      fullName: type === 'ADMIN' ? 'Mock Administrator' : `Mock ${type}`,
      name: type === 'ADMIN' ? 'Mock Administrator' : `Mock ${type}`,
      role: type,
      isActive: true,
      isVerified: true,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    setUser(mockUser);
    setUserProfile(mockProfile);
    setUserType(type);
    setIsAuthenticated(true);
    setIsMockMode(true);
    
    // Store in localStorage for persistence
    localStorage.setItem('mockAuth', JSON.stringify({
      user: mockUser,
      profile: mockProfile,
      type: type
    }));
    
    return Promise.resolve({ user: mockUser, profile: mockProfile });
  };

  const mockLogout = () => {
    console.log('🔧 Mock logout');
    setUser(null);
    setUserProfile(null);
    setUserType(null);
    setIsAuthenticated(false);
    setIsMockMode(false);
    localStorage.removeItem('mockAuth');
    return Promise.resolve();
  };

  useEffect(() => {
    console.log('🔥 Setting up auth listener...');
    
    // Check for mock session first
    const mockAuth = localStorage.getItem('mockAuth');
    if (mockAuth) {
      try {
        const { user, profile, type } = JSON.parse(mockAuth);
        console.log('🔧 Restoring mock session:', type);
        setUser(user);
        setUserProfile(profile);
        setUserType(type);
        setIsAuthenticated(true);
        setIsMockMode(true);
        setLoading(false);
        return;
      } catch (error) {
        console.error('Error restoring mock session:', error);
        localStorage.removeItem('mockAuth');
      }
    }

    // If no mock session, try Firebase
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      console.log('🔥 Auth state changed:', !!firebaseUser);
      setLoading(true);
      setIsMockMode(false);
      
      if (firebaseUser) {
        console.log('✅ User authenticated:', firebaseUser.email);
        setUser(firebaseUser);
        setIsAuthenticated(true);
        
        try {
          // Get user profile from Firebase
          const userDoc = await getUser(firebaseUser.uid);
          
          if (userDoc) {
            console.log('📋 User profile found:', userDoc.userType);
            setUserType(userDoc.userType);
            
            // Get detailed profile based on user type
            let detailedProfile = null;
            if (userDoc.userType === 'DONOR') {
              detailedProfile = await getDonorByFirebaseUid(firebaseUser.uid);
            } else if (userDoc.userType === 'NEEDY') {
              detailedProfile = await getNeedyByFirebaseUid(firebaseUser.uid);
            } else if (userDoc.userType === 'ADMIN') {
              // Import admin function dynamically
              const { getAdminByFirebaseUid } = await import('../services/firebaseApi');
              detailedProfile = await getAdminByFirebaseUid(firebaseUser.uid);
            }
            
            setUserProfile(detailedProfile || userDoc);
            
            // Cache for offline access
            localStorage.setItem('userType', userDoc.userType);
            localStorage.setItem('userProfile', JSON.stringify(detailedProfile || userDoc));
          } else {
            console.log('📋 No user profile found - checking if admin...');
            
            // Check if user is admin (even if no user doc exists)
            try {
              const { getAdminByFirebaseUid } = await import('../services/firebaseApi');
              const adminProfile = await getAdminByFirebaseUid(firebaseUser.uid);
              
              if (adminProfile) {
                console.log('📋 Admin profile found');
                setUserType('ADMIN');
                setUserProfile(adminProfile);
                localStorage.setItem('userType', 'ADMIN');
                localStorage.setItem('userProfile', JSON.stringify(adminProfile));
              } else {
                console.log('📋 No profile found - new user');
                setUserType('NEW');
                setUserProfile(null);
                localStorage.removeItem('userType');
                localStorage.removeItem('userProfile');
              }
            } catch (adminError) {
              console.error('❌ Error checking admin profile:', adminError);
              setUserType('NEW');
              setUserProfile(null);
              localStorage.removeItem('userType');
              localStorage.removeItem('userProfile');
            }
          }
        } catch (error) {
          console.error('❌ Error fetching user profile:', error);
          // Fallback to cached data
          const cachedUserType = localStorage.getItem('userType');
          const cachedUserProfile = localStorage.getItem('userProfile');
          
          if (cachedUserType && cachedUserProfile) {
            console.log('📋 Using cached profile data');
            setUserType(cachedUserType);
            setUserProfile(JSON.parse(cachedUserProfile));
          } else {
            setUserType('NEW');
            setUserProfile(null);
          }
        }
      } else {
        console.log('❌ No user authenticated');
        setUser(null);
        setIsAuthenticated(false);
        setUserType(null);
        setUserProfile(null);
        
        // Clear cached data
        localStorage.removeItem('userType');
        localStorage.removeItem('userProfile');
      }
      
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const updateUserProfile = async (profile, type) => {
    console.log('🔧 updateUserProfile called:', { profile, type });
    
    try {
      setUserType(type);
      setUserProfile(profile);
      
      // Update cache
      localStorage.setItem('userType', type);
      localStorage.setItem('userProfile', JSON.stringify(profile));
      
      console.log('✅ User profile updated successfully');
    } catch (error) {
      console.error('❌ Error updating user profile:', error);
      throw error;
    }
  };

  const refreshUserProfile = async () => {
    if (!user) return;
    
    try {
      console.log('🔄 Refreshing user profile...');
      const userDoc = await getUser(user.uid);
      
      if (userDoc) {
        setUserType(userDoc.userType);
        
        let detailedProfile = null;
        if (userDoc.userType === 'DONOR') {
          detailedProfile = await getDonorByFirebaseUid(user.uid);
        } else if (userDoc.userType === 'NEEDY') {
          detailedProfile = await getNeedyByFirebaseUid(user.uid);
        } else if (userDoc.userType === 'ADMIN') {
          const { getAdminByFirebaseUid } = await import('../services/firebaseApi');
          detailedProfile = await getAdminByFirebaseUid(user.uid);
        }
        
        setUserProfile(detailedProfile || userDoc);
        
        // Update cache
        localStorage.setItem('userType', userDoc.userType);
        localStorage.setItem('userProfile', JSON.stringify(detailedProfile || userDoc));
        
        console.log('✅ User profile refreshed');
      } else {
        // Check if admin even without user doc
        try {
          const { getAdminByFirebaseUid } = await import('../services/firebaseApi');
          const adminProfile = await getAdminByFirebaseUid(user.uid);
          
          if (adminProfile) {
            setUserType('ADMIN');
            setUserProfile(adminProfile);
            localStorage.setItem('userType', 'ADMIN');
            localStorage.setItem('userProfile', JSON.stringify(adminProfile));
            console.log('✅ Admin profile refreshed');
          }
        } catch (adminError) {
          console.error('❌ Error checking admin during refresh:', adminError);
        }
      }
    } catch (error) {
      console.error('❌ Error refreshing user profile:', error);
    }
  };

  const value = {
    user,
    userProfile,
    userType,
    loading,
    isAuthenticated,
    updateUserProfile,
    refreshUserProfile,
    // Mock mode functions
    mockLogin,
    mockLogout,
    isMockMode
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};